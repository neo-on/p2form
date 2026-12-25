const fs = require('fs');
const path = require('path');
const axios = require('axios');
const { interpretNswsResponse } = require('./nswsResponse');

const REQUIRED_ENV = ['NSWS_API_URL', 'NSWS_ACCESS_ID', 'NSWS_ACCESS_SECRET', 'NSWS_API_KEY'];
const TIMEOUT_MS = 30000;

/** Failures that happen before the request leaves this server, so nothing was filed. */
const NEVER_SENT = new Set([
  'ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'EHOSTUNREACH', 'ENETUNREACH',
  'ERR_INVALID_URL', 'CERT_HAS_EXPIRED', 'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'ERR_TLS_CERT_ALTNAME_INVALID'
]);

/**
 * Settings whose value was cut off while loading .env.
 *
 * The NSWS secret and key contain a "#". Unquoted, dotenv takes the rest of the line for
 * a comment, so `KEY=Abc#123` silently loads as "Abc" and NSWS refuses the credentials.
 */
function truncatedNswsConfig(envText) {
  return REQUIRED_ENV.filter(key => {
    const line = new RegExp(`^\\s*(?:export\\s+)?${key}\\s*=\\s*([^"'\`\\s#]+)#`, 'm').exec(envText);
    return line && process.env[key] === line[1];
  });
}

function readEnvFile() {
  try {
    return fs.readFileSync(path.join(process.cwd(), '.env'), 'utf8');
  } catch (err) {
    return ''; // Docker and CI pass real environment variables instead of a file.
  }
}

/** Human-readable problems with the NSWS settings; empty when they are usable. */
function nswsConfigProblems(envText = readEnvFile()) {
  const missing = REQUIRED_ENV.filter(key => !String(process.env[key] || '').trim());
  return [
    ...missing.map(key => `${key} is missing`),
    ...truncatedNswsConfig(envText).map(key => `${key} is cut off at the "#": put the value in double quotes in .env`)
  ];
}

/**
 * Posts a payload to saveP2Data and classifies what happened:
 *
 *   accepted    - NSWS returned an acknowledgement id
 *   rejected    - NSWS answered and did not record the filing
 *   unreachable - the request never left this server
 *   unknown     - it may have been recorded (timeout, dropped connection, HTTP 5xx)
 *
 * "unknown" is separate on purpose. A filing cannot be withdrawn, so the user must check
 * with NSWS before resending rather than being told the submission failed.
 */
async function sendToNsws(p2Json) {
  try {
    const response = await axios.post(process.env.NSWS_API_URL, p2Json, {
      headers: {
        'Content-Type': 'application/json',
        'access-id': process.env.NSWS_ACCESS_ID,
        'access-secret': process.env.NSWS_ACCESS_SECRET,
        'api-key': process.env.NSWS_API_KEY
      },
      timeout: TIMEOUT_MS
    });

    const { accepted, uniqueId, message } = interpretNswsResponse(response.data);
    return {
      outcome: accepted ? 'accepted' : 'rejected',
      statusCode: response.status,
      uniqueId,
      message,
      data: response.data
    };
  } catch (err) {
    if (err.response) {
      const { status, data } = err.response;
      return {
        outcome: status >= 500 ? 'unknown' : 'rejected',
        statusCode: status,
        uniqueId: '',
        message: interpretNswsResponse(data).message,
        data
      };
    }
    return {
      outcome: NEVER_SENT.has(err.code) ? 'unreachable' : 'unknown',
      statusCode: null,
      uniqueId: '',
      message: err.message,
      data: { error: err.code || 'NETWORK_ERROR', message: err.message }
    };
  }
}

module.exports = { sendToNsws, nswsConfigProblems };
