export function config(env: NodeJS.ProcessEnv) {
  function required(key: string) {
    const value = env[key]?.trim()
    if (!value) throw Error('Missing ' + key)
    return value
  }
  function number(key: string, max: number) {
    const n = Number(required(key))
    if (!Number.isInteger(n) || n < 1 || n > max) throw Error('Invalid ' + key)
    return n
  }
  const mode = required('NODE_ENV')
  if (!['development','test','production'].includes(mode)) throw Error('Invalid NODE_ENV')
  const level = required('LOG_LEVEL')
  if (!['info','error'].includes(level)) throw Error('Invalid LOG_LEVEL')
  const origins = new Set(required('ALLOWED_ORIGINS').split(',').map(s => s.trim()))
  for (const origin of origins) {
    const url = URL.parse(origin)
    if (!url || url.origin !== origin || !['https:', 'http:'].includes(url.protocol)
        || origin.includes('*') || (mode === 'production' && url.protocol !== 'https:'))
      throw Error('Invalid ALLOWED_ORIGINS')
  }
  if (!origins.has(required('CLIENT_URL'))) throw Error('CLIENT_URL must be allowed')
  if (env.MONGODB_URI && !/^mongodb(\+srv)?:\/\/[^/\s]+/.test(env.MONGODB_URI))
    throw Error('Invalid MONGODB_URI')
  return {origins, level, port: number('PORT',65535), limit: number('BODY_LIMIT_BYTES',10485760)}
}
export type Settings = ReturnType<typeof config>
