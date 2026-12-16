// Issue a license from the command line: npm run issue -- you@acme.com team 5 365
import { issueLicense, type Edition } from '../src/license.ts'

const [email, edition = 'pro', seats = '1', days] = process.argv.slice(2)
if (!email) {
  console.error('Usage: npm run issue -- <email> [pro|team|enterprise] [seats] [days]')
  process.exit(2)
}
const key = await issueLicense({ email, edition: edition as Edition, seats: Number(seats), exp: days ? Date.now() + Number(days) * 86_400_000 : null, source: 'cli' })
console.log(key)
