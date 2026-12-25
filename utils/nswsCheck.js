/**
 * `npm run nsws:check` - can this server reach NSWS with its current .env?
 *
 * Sends one plain GET without credentials. It never posts a payload, because every
 * accepted saveP2Data request is a real filing that cannot be withdrawn.
 */
require('dns').setDefaultResultOrder('ipv4first');
require('dotenv').config();
const axios = require('axios');
const { nswsConfigProblems } = require('./nswsClient');

async function main() {
  const problems = nswsConfigProblems();
  if (problems.length) {
    problems.forEach(problem => console.error(`FAIL  ${problem}`));
    return 1;
  }

  const url = process.env.NSWS_API_URL;
  console.log(`URL            ${url}`);
  console.log(`Payload shape  ${process.env.NSWS_PAYLOAD_SHAPE === 'flat' ? 'flat (previous format)' : 'wrapped (NSWS sample)'}`);

  try {
    const res = await axios.get(url, { timeout: 15000, validateStatus: () => true });
    if (res.status === 403) {
      console.error('FAIL  HTTP 403. The host answers but refuses this server: ask NSWS to whitelist its public IP.');
      return 1;
    }
    if (res.status === 404) {
      console.error('FAIL  HTTP 404. The host answers but the path is unknown: check NSWS_API_URL.');
      return 1;
    }
    // 401/405 are expected here: the endpoint only takes POST requests with credentials.
    console.log(`OK    NSWS answered with HTTP ${res.status}. Nothing was filed; credentials are only proven by a real filing.`);
    return 0;
  } catch (err) {
    console.error(`FAIL  No answer (${err.code || err.message}). If other sites work from this server, its IP is probably not whitelisted.`);
    return 1;
  }
}

main().then(code => { process.exitCode = code; });
