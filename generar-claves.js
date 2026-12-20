// Genera la clave de firma de los documentos. Ejecútalo una sola vez:  npm run claves
// Copia el valor en Railway como variable FIRMA_CLAVE_PRIVADA y guárdalo en un lugar seguro.
// Si se pierde, los documentos ya emitidos dejan de poder verificarse; si se filtra, cualquiera podría firmar.
'use strict';
const crypto = require('crypto');
const { privateKey } = crypto.generateKeyPairSync('ed25519');
const der = privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64');
console.log('\nFIRMA_CLAVE_PRIVADA=' + der + '\n');
console.log('Guárdala como variable de entorno en Railway (Variables). No la subas a GitHub ni la compartas.\n');
