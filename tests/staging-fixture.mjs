import {randomBytes} from 'node:crypto'
import {stagingDatabase,stagingUser} from '../src/staging.ts'

export const stagingClient="https://caresync-fixture.vercel.app"
// Generated configuration only. No real URL, credentials or MongoDB network connection.
export function stagingEnv(changes={}){
  return {NODE_ENV:'production',DEPLOYMENT_ENV:'staging',PASSWORD_RECOVERY_MODE:'disabled',
    CLIENT_URL:stagingClient,ALLOWED_ORIGINS:stagingClient,PUBLIC_API_ORIGIN:stagingClient,CARESYNC_STAGING_ORIGIN:stagingClient,CARESYNC_PROXY_SECRET:randomBytes(32).toString("base64url"),
    PORT:'10000',LOG_LEVEL:'error',BODY_LIMIT_BYTES:'65536',SESSION_TTL_SECONDS:'3600',PASSWORD_RESET_TTL:'900',
    MONGODB_DB_NAME:stagingDatabase,
    MONGODB_URI:'mongodb+srv://'+stagingUser+':synthetic-unused@fixture.mongodb.net/'+stagingDatabase+'?authSource=admin',
    JWT_SECRET:randomBytes(32).toString('base64url'),...changes}
}
